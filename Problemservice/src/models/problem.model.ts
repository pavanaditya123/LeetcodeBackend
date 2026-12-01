import mongoose from 'mongoose';

export interface ItestCase {
    input:string;
    output:string;
}

export interface IProblem extends mongoose.Document{
    title:string;
    description:string;
    difficulty:"Easy" | "Medium" | "Hard";
    createdAt:Date;
    updatedAt:Date;
    editorial?:string;
    testCases:ItestCase[]; 
}

const testSchema = new mongoose.Schema<ItestCase>({
    input:{
        type:String,
        required:[true,"INPUT is required"]
    },
    output:{
        type:String,
        required:[true,"OUTPUT is required"]
    }
},
    {
        //_id:false this s onyl required if we dont want to genete an unique id for a tescase 
    }
)

const problemSchema = new mongoose.Schema<IProblem>({
    title:{
        type:String,
        required:[true,"Title is required"],
        maxlength:[100,"title cannot be more than 100 characters"],
        trim:true,
        unique:true
    },
    description:{
        type:String,
        required:[true,"Description is required"],
        trim:true,
    },
    difficulty:{
        type:String,
        enum:{
            values:["Easy","Medium","Hard"],
            message:"invalid difficulty value",
        },
        default:"Easy",
        required:[true,"Difficulty is required"]
    },
    editorial:{
        type:String,
        trim:true,
    },
    testCases:{
        type:[testSchema],
        validate:{
            validator:function(value:ItestCase[]){
                return value.length>0;
            },
            message:"At least one test case is required"        
        }
    }
},
    {
        timestamps:true
    }
)


// Indexes match the queries the API actually runs:
// - `title` is already indexed by `unique: true`.
// - List by difficulty, newest first, with _id as a tie-breaker so cursor
//   pagination is stable even when two problems share a createdAt.
// - The same ordering without a difficulty filter.
// `difficulty` alone is covered by the compound index's prefix.
problemSchema.index({ difficulty: 1, createdAt: -1, _id: -1 });
problemSchema.index({ createdAt: -1, _id: -1 });

export const Problem=mongoose.model<IProblem>('Problem',problemSchema);
